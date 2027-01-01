process.env.TZ = 'Asia/Taipei';
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWatch, missed, moves, watchStats, sleepText } from '../js/watch.js';
import { mergeStates } from '../js/sync.js';
import { normalizeState } from '../js/storage.js';
import { allActivity } from '../js/ledger.js';
import { buildSummary } from '../js/summary.js';
import { diffState, snapOf } from '../js/relaycore.js';

const W = (o = {}) => normalizeWatch({ date: '2026-01-05', ts: 10, upto: 1440, off: [], kcal: 400, ...o });
const X = (hh, minutes, o = {}) => ({ id: 'x' + hh, date: '2026-01-05', at: new Date(2026, 0, 5, hh, 0).toISOString(), type: 'bball', minutes, kcal: 600, ...o });
const sum = S => allActivity(S).reduce((a, x) => a + x.kcal, 0);

test('沒有的欄位不補 0，不合理的丟掉', () => {
  const w = normalizeWatch({ date: '2026-01-05', steps: 0, hrAvg: 0, sleep: null, kcal: 'x', upto: 9999, off: [[600, 500], [60, 90], 'a'] });
  assert.equal(w.id, 'w2026-01-05'); assert.equal(w.steps, 0);
  for (const k of ['hrAvg', 'sleep', 'kcal']) assert.ok(!(k in w), k);
  assert.equal(w.upto, 1440); assert.deepEqual(w.off, [[60, 90]]);
  assert.equal(normalizeWatch({ date: 'bad' }), null);
});
test('戴著手錶時手動記的運動不再加', () => {
  assert.equal(sum({ watch: [W()], exercise: [X(18, 60)] }), 400);
});
test('沒戴的時段才補手動的，按分鐘比例', () => {
  assert.equal(sum({ watch: [W({ off: [[18 * 60, 19 * 60]] })], exercise: [X(18, 60)] }), 1000);
  assert.equal(sum({ watch: [W({ off: [[18 * 60, 18 * 60 + 30]] })], exercise: [X(18, 60)] }), 700);
});
test('手錶還沒讀到的時間先算手動的', () => {
  assert.equal(sum({ watch: [W({ upto: 12 * 60 })], exercise: [X(18, 60)] }), 1000);
});
test('跨過半夜：看隔天的手錶', () => {
  const x = X(23, 120);
  assert.equal(missed(x, { '2026-01-05': W() }), 0.5);
  assert.equal(missed(x, { '2026-01-05': W(), '2026-01-06': W({ date: '2026-01-06' }) }), 0);
});
test('手錶有熱量的那天不再加 Health Connect；沒有熱量就照舊', () => {
  const activity = [{ date: '2026-01-05', kcal: 300, src: 'p' }, { date: '2026-01-04', kcal: 200, src: 'p' }];
  assert.equal(sum({ watch: [W()], activity }), 600);
  assert.equal(sum({ watch: [W({ kcal: undefined })], activity, exercise: [X(18, 60)] }), 1100);
});
test('比對不會改到原本的記錄', () => {
  const S = { watch: [W()], exercise: [X(18, 60)], activity: [{ date: '2026-01-05', kcal: 300 }] }, before = JSON.stringify(S);
  moves(S); assert.equal(JSON.stringify(S), before);
  assert.equal(moves(S).manual[0].full, 600);
});
test('合併：手錶看每筆自己的時間，不看整份誰新', () => {
  const phone = normalizeState({ ts: 100, watch: [W({ ts: 10, steps: 1000 })] });
  const mac = { ts: 50, meals: [], watch: [W({ ts: 40, steps: 5000 })] };
  assert.equal(mergeStates(phone, mac).watch[0].steps, 5000);
  assert.equal(mergeStates(mac, phone).watch[0].steps, 5000);
  const old = { ts: 200, meals: [], watch: [W({ ts: 5, steps: 1 })] };
  assert.equal(mergeStates(phone, old).watch[0].steps, 1000);
});
test('備案同步只送有改到的手錶記錄', () => {
  const a = normalizeState({ watch: [W()] }), snap = snapOf(a);
  assert.equal(diffState(a, snap), null);
  a.watch[0].steps = 9; assert.equal(diffState(a, snap).watch.length, 1);
});
test('自動匯入改過的記號存檔後還在', () => {
  const a = normalizeState({ activity: [{ date: '2026-01-05', kcal: 50, src: 'p', hc: 180, edited: true }, { date: '2026-01-06', kcal: 9, src: 'p' }] }).activity;
  assert.deepEqual(a[0], { date: '2026-01-05', kcal: 50, src: 'p', edited: true, hc: 180 });
  assert.deepEqual(a[1], { date: '2026-01-06', kcal: 9, src: 'p' });
});
test('平均與摘要文字', () => {
  const l = [W({ sleep: 400, steps: 4000 }), W({ date: '2026-01-06', sleep: 420 })];
  const s = watchStats(l, '2026-01-01', '2026-01-31');
  assert.equal(s.sleep, 410); assert.equal(s.steps, 4000); assert.equal(s.hrAvg, null);
  assert.equal(sleepText(410), '6 小時 50 分'); assert.equal(sleepText(420), '7 小時');
  const t = buildSummary(normalizeState({ watch: l }), {}, '2026-01-07');
  assert.match(t, /■ 手錶/); assert.match(t, /睡眠 6 小時 50 分、4000 步/);
});
