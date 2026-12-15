import test from 'node:test';
import assert from 'node:assert/strict';
import { frequentMeals } from '../js/foods.js';

const D = 864e5, now = Date.parse('2026-11-18T12:00:00Z');
const meal = (g, daysAgo, name, qty = 1, points = 3) => ({ group: g, at: new Date(now - daysAgo * D).toISOString(), name, qty, unit: 'serving', points });

test('常吃：同樣內容的餐合在一起，次數多的排前面，附最近一次的品項', () => {
  const ms = [
    meal('a', 1, '蛋餅'), meal('a', 1, '豆漿', 1, 2),
    meal('b', 3, '豆漿', 1, 2), meal('b', 3, '蛋餅'),
    meal('c', 5, '蛋餅'), meal('c', 5, '豆漿', 1, 2),
    meal('d', 2, '牛肉麵', 1, 9),
    meal('e', 90, '舊的', 1, 1),                 // 超過 60 天不算
    meal('f', 4, '蛋餅', 2), meal('f', 4, '豆漿', 1, 2), // 份量不同 → 另一組
  ];
  const r = frequentMeals(ms, now);
  assert.equal(r[0].count, 3);
  assert.equal(r[0].points, 5);
  assert.equal(r[0].items[0].group, 'a');
  assert.ok(r[0].label.includes('蛋餅') && r[0].label.includes('豆漿'));
  assert.equal(r.length, 3);
  assert.ok(!r.some(x => x.label === '舊的'));
});

test('過去吃過的餐：一樣的只留最近一次、最近的在前、可搜尋、不含先存的', async () => {
  const { pastMeals } = await import('../js/foods.js');
  const now = Date.parse('2026-12-15T04:00:00Z');
  const m = (id, group, at, name, extra = {}) => ({ id, group, at, name, qty: 1, unit: 'serving', points: 5, per: {}, ...extra });
  const meals = [
    m('a', 'g1', '2026-12-10T01:00:00Z', '牛肉乾'),
    m('b', 'g2', '2026-12-13T01:00:00Z', '牛肉乾'),
    m('c', 'g3', '2026-12-12T01:00:00Z', '味噌湯麵'), m('d', 'g3', '2026-12-12T01:00:00Z', '蛋餃'),
    m('e', 'g4', '2026-12-15T05:00:00Z', '爆米花', { pending: true }),
  ];
  const r = pastMeals(meals, '', now);
  assert.equal(r.length, 2);
  assert.equal(r[0].label, '牛肉乾'); assert.equal(r[0].count, 2); assert.equal(r[0].items[0].id, 'b');
  assert.equal(r[1].points, 10);
  assert.deepEqual(pastMeals(meals, '蛋餃', now).map(x => x.label), ['味噌湯麵＋蛋餃']);
});
