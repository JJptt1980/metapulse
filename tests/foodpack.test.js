import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchPack, packItem, validPack } from '../js/foodpack.js';
import { itemTotals } from '../js/units.js';

const pack = { id: 't', version: '2026-01-01', cats: ['a'], rows: [
  ['白飯', '', 0, '熟', 183, 3.1, 41, 0.3, 0.6, 0],
  ['糙米飯', '', 0, '熟', 180, 3.5, 38, 1, 1.8, 0],
  ['雞蛋', '土雞蛋', 0, '生', 134, 12.1, 0, 9, 0, 55],
  ['飯糰', '', 0, '', 200, 5, 40, 2, 1, 0],
] };

test('食物庫：開頭相符排前面、名字短的優先', () => {
  assert.deepEqual(searchPack(pack, '飯').map(r => r[0]), ['飯糰', '白飯', '糙米飯']);
  assert.deepEqual(searchPack(pack, '土雞').map(r => r[0]), ['雞蛋']);   // 俗名也找得到
  assert.deepEqual(searchPack(pack, ''), []);
  assert.deepEqual(searchPack(null, '飯'), []);
});

test('食物庫：轉成品項，100 g 為一份；有單位重就預設吃一個', () => {
  const egg = packItem(pack.rows[2]);
  assert.equal(egg.unit, 'g'); assert.equal(egg.qty, 55); assert.equal(egg.servingGrams, 100);
  assert.equal(egg.name, '雞蛋（生）');
  const t = itemTotals(egg);
  assert.equal(Math.round(t.kcal), Math.round(134 * 0.55));
  assert.equal(packItem(pack.rows[0]).qty, 100);
});

test('食物庫：安裝包檔案格式正確', () => {
  const p = JSON.parse(readFileSync(new URL('../data/tw-foods.json', import.meta.url), 'utf8'));
  assert.ok(validPack(p));
  assert.ok(p.rows.length > 2000);
  assert.ok(searchPack(p, '白飯').length > 0);
  assert.equal(validPack({ id: 'x', version: '1', rows: [] }), false);
});
