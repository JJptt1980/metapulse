import test from 'node:test';
import assert from 'node:assert/strict';
import { isMine, eatsDiff, sendEats, EATS_DAYS } from '../js/eats.js';
import { deriveKeys, open, collect } from '../js/relaycore.js';
import { mergeStates, sameData } from '../js/sync.js';
import { normalizeState } from '../js/storage.js';

const NOW = Date.parse('2026-01-31T04:00:00Z'), ago = d => new Date(NOW - d * 86400000).toISOString();
const M = (id, d = 1, o = {}) => ({ id, group: 'g' + id, at: ago(d), name: '餐' + id, kcal: 500, points: 10, thumb: 'data:x', ...o });
const MAC = 'https://mac.example.ts.net';
const run = async (o, fail) => {
  const got = [];
  const done = await sendEats({ dev: 'd1', now: NOW, sent: {}, hosts: [MAC], ...o, post: async (h, body) => { got.push([h, body]); return !(fail && fail(got.length)); } });
  return { got, done };
};

test('只認 https、網域結尾是 .ts.net 的主機', () => {
  assert.ok(isMine(MAC)); assert.ok(isMine(MAC + ':8443/x'));
  for (const u of ['https://ntfy.envs.net', 'http://mac.example.ts.net', 'https://evil.com/.ts.net', 'https://a.ts.net.evil.com', 'https://fakets.net', 'x']) assert.ok(!isMine(u), u);
});
test('只送四個欄位；還沒吃的、太久以前的不送', () => {
  const { list } = eatsDiff([M('a'), M('b', 1, { pending: true }), M('c', EATS_DAYS + 1)], {}, NOW);
  assert.deepEqual(list, [{ id: 'a', group: 'ga', at: ago(1), name: '餐a' }]);
});
test('沒改不重送；改過、吃了、刪掉、改回還沒吃才送', () => {
  const s = eatsDiff([M('a'), M('b'), M('p', 1, { pending: true })], {}, NOW).sent;
  assert.deepEqual(eatsDiff([M('a', 1, { kcal: 9 }), M('b')], s, NOW).list, []);
  assert.deepEqual(eatsDiff([M('a', 2), M('p')], s, NOW).list.map(x => [x.id, x.del]), [['a', undefined], ['p', undefined], ['b', 1]]);
  assert.deepEqual(eatsDiff([M('a', 1, { pending: true }), M('b')], s, NOW).list, [{ id: 'a', del: 1 }]);
});
test('過了 60 天不會被當成刪掉', () => {
  const s = eatsDiff([M('a', 59)], {}, NOW).sent, d = eatsDiff([M('a', 59)], s, NOW + 5 * 86400000);
  assert.deepEqual(d, { list: [], sent: {} });
});
test('沒有自己的主機就什麼都不送；有的話也不送公開轉信站', async () => {
  const key = (await deriveKeys('測試密碼1')).keyB64;
  assert.equal((await run({ meals: [M('a')], key, hosts: ['https://ntfy.envs.net'] })).got.length, 0);
  const r = await run({ meals: [M('a')], key, hosts: ['https://ntfy.envs.net', MAC] });
  assert.ok(r.got.length && r.got.every(x => x[0] === MAC));
});
test('送出去的解得開、看不到原文；送成功後不再送；中途失敗整批重送', async () => {
  const key = (await deriveKeys('測試密碼2')).keyB64;
  const meals = Array.from({ length: 300 }, (_, i) => M('m' + i, i % 50, { name: Math.random().toString(36) + '飯' }));
  const a = await run({ meals, key }, n => n === 2);
  assert.ok(a.got.length === 2); assert.deepEqual(a.done, {});
  const b = await run({ meals, key, sent: a.done });
  assert.ok(b.got.length > 2);
  const box = {}; let full; for (const [, x] of b.got) { assert.ok(!x.includes('eats')); full = collect(box, JSON.parse(x)) || full; }
  const d = await open(full, key);
  assert.deepEqual(Object.keys(d), ['eats']); assert.equal(d.eats.length, 300);
  assert.equal((await run({ meals, key, sent: b.done })).got.length, 0);
});
test('另一支還沒更新的手機收到 eats，原本的資料不會變', () => {
  const S = normalizeState({ ts: 5, meals: [M('a')], profile: { height: 170 }, prefs: { weekStart: 'mon' } });
  const r = normalizeState(mergeStates(JSON.parse(JSON.stringify(S)), { meals: [], deleted: {}, eats: [{ id: 'a', group: 'ga', at: ago(3), name: 'x' }, { id: 'a', del: 1 }] }));
  assert.ok(sameData(r, S)); assert.deepEqual(r.meals, S.meals); assert.deepEqual(r.profile, S.profile); assert.ok(!('eats' in r));
});
