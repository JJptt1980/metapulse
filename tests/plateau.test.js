import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plateauCompare, plateauText } from '../js/plateau.js';

// 假資料
const day = (n) => { const d = new Date(Date.UTC(2026, 0, 1) + n * 864e5); return d.toISOString().slice(0, 10); };
const at = (n, h = 12) => new Date(day(n) + 'T' + String(h).padStart(2, '0') + ':00:00').toISOString();
const base = () => ({ entries: [], meals: [], fasts: [], activity: [], exercise: [], symptoms: [], profile: { height: 170, targetWeight: 70 } });

test('兩段日期切分', () => {
  const c = plateauCompare(base(), '2026-03-01', 4);
  assert.equal(c.recent.to, '2026-03-01');
  assert.equal(c.recent.from, '2026-02-02');
  assert.equal(c.prev.to, '2026-02-01');
  assert.equal(c.prev.from, '2026-01-05');
  assert.equal(c.recent.days, 28);
});

test('沒資料：null 和「沒記錄」，不算停滯', () => {
  const c = plateauCompare(base(), '2026-03-01');
  assert.equal(c.recent.weight.avg, null);
  assert.equal(c.recent.weight.change, null);
  assert.equal(c.recent.food.kcal, null);
  assert.equal(c.recent.symptoms, null);
  assert.equal(c.plateau, false);
  const t = plateauText(base(), '2026-03-01');
  assert.match(t, /最近 4 週/);
  assert.match(t, /前 4 週/);
  assert.match(t, /沒記錄/);
});

test('體重持平＝停滯；前一段有在掉', () => {
  const S = base();
  for (let i = 0; i < 56; i++) S.entries.push({ date: day(i), wt: i < 28 ? 90 - i * 0.1 : 87.3 });
  const c = plateauCompare(S, day(55));
  assert.equal(c.recent.weight.change, 0);
  assert.ok(c.prev.weight.change < -1);
  assert.equal(c.plateau, true);
});

test('體重還在掉就不算停滯', () => {
  const S = base();
  for (let i = 0; i < 28; i++) S.entries.push({ date: day(i), wt: 90 - i * 0.1 });
  assert.equal(plateauCompare(S, day(27)).plateau, false);
});

test('飲食、斷食、運動、劑量、副作用', () => {
  const S = base();
  S.meals.push({ id: 'm1', at: at(50), kcal: 600, points: 15, protein: 40, carb: 50, fat: 20, fiber: 5 });
  S.meals.push({ id: 'm2', at: at(51), kcal: 800, points: 20, protein: 60, carb: 70, fat: 30, fiber: 7 });
  S.meals.push({ id: 'm3', at: at(10), kcal: 1000, points: 25, protein: 80, carb: 90, fat: 40, fiber: 9 });
  S.exercise.push({ date: day(50), type: 'weights', kcal: 280 });
  S.entries.push({ date: day(10), dose: 5 }, { date: day(50), dose: 7.5 });
  S.symptoms.push({ id: 'sx' + day(50), date: day(50), nausea: 2, constip: 0, diarrhea: 0, appetite: 1, tired: 0 });
  const c = plateauCompare(S, day(55));
  assert.equal(c.recent.food.loggedDays, 2);
  assert.equal(c.recent.food.kcal, 700);
  assert.equal(c.recent.food.protein, 50);
  assert.equal(c.prev.food.kcal, 1000);
  assert.equal(c.recent.exercise.strength, 1);
  assert.equal(c.recent.exercise.kcalPerDay, 10);
  assert.equal(c.recent.dose.last, 7.5);
  assert.equal(c.prev.dose.last, 5);
  assert.equal(c.doseChanged, true);
  assert.equal(c.recent.symptoms.nausea, 2);
  const t = plateauText(S, day(55));
  assert.match(t, /每天蛋白質：最近 4 週 50 g｜前 4 週 80 g/);
  assert.match(t, /兩段期間劑量不同/);
  assert.match(t, /噁心/);
});
