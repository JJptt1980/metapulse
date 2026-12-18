import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePeriod, periodStats, predictNext, periodBands } from '../js/periods.js';

test('經期：正規化', () => {
  assert.deepEqual(normalizePeriod({ date: '2026-12-01', days: 6 }), { id: 'pd2026-12-01', date: '2026-12-01', days: 6 });
  assert.equal(normalizePeriod({ date: 'x' }), null);
  assert.equal(normalizePeriod({ date: '2026-12-01', days: 40 }).days, undefined);
});

test('經期：不到 2 次用 28 天、5 天', () => {
  const s = periodStats([{ date: '2026-12-01' }]);
  assert.equal(s.cycle, 28); assert.equal(s.days, 5); assert.equal(s.fromRecords, false);
});

test('經期：平均週期，漏記一次（間隔太長）不算', () => {
  const s = periodStats([{ date: '2026-08-01' }, { date: '2026-08-31' }, { date: '2026-10-30' }, { date: '2026-11-29', days: 4 }]);
  assert.equal(s.cycle, 30); assert.equal(s.days, 4); assert.equal(s.fromRecords, true);
});

test('經期：預估下 3 次', () => {
  const p = predictNext([{ date: '2026-11-01' }, { date: '2026-11-29' }], '2026-12-18');
  assert.deepEqual(p.map(x => x.date), ['2026-12-27', '2027-01-24', '2027-02-21']);
});

test('經期：圖表區段（經前、經期、預估）只回傳範圍內', () => {
  const b = periodBands([{ date: '2026-12-01', days: 5 }], '2026-12-10', '2026-11-20', '2026-12-31');
  assert.deepEqual(b.find(x => x.kind === 'period'), { from: '2026-12-01', to: '2026-12-05', kind: 'period' });
  assert.deepEqual(b.find(x => x.kind === 'pre'), { from: '2026-11-24', to: '2026-11-30', kind: 'pre' });
  assert.deepEqual(b.find(x => x.kind === 'pred'), { from: '2026-12-22', to: '2026-12-31', kind: 'pred' });
});
