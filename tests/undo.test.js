import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyImport, undoImport, hasUndo, UNDO_KEY } from '../js/undo.js';
import { normalizeEntry } from '../js/storage.js';

const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
let n = 0; const uid = p => p + Date.now().toString(36) + 'x' + String(n++).padStart(3, '0');
const E = (id, o) => normalizeEntry({ id, date: '2026-11-16', ...o });
const rec = o => { const { id, ...r } = E('x', { src: 'omron', ...o }); return r; };
const act = (date, kcal) => ({ date, kcal, src: 'w' });

function setup() {
  const st = store(), S = { entries: [E('a', { wt: 80 }), E('b', { wt: 79 })], activity: [act('2026-11-15', 100)] };
  applyImport(S, { add: [rec({ wt: 78 }), rec({ sys: 120, dia: 80 })], merge: [{ id: 'a', fill: { fat: 25, mus: 30 } }], act: { add: [act('2026-11-16', 200)], update: [act('2026-11-15', 150)] } }, uid, st);
  return { st, S };
}

test('匯入後馬上復原：和匯入前一樣', () => {
  const { st, S } = setup();
  assert.equal(S.entries.length, 4); assert.equal(hasUndo(st), true);
  assert.deepEqual(undoImport(S, st), { removed: 2, restored: 1, kept: 0 });
  assert.deepEqual(S.entries, [E('a', { wt: 80 }), E('b', { wt: 79 })]);
  assert.deepEqual(S.activity, [act('2026-11-15', 100)]);
  assert.equal(hasUndo(st), false);
});

test('匯入後手動新增、修改、刪除的都留著', () => {
  const { st, S } = setup();
  S.entries.push(E('mine', { wt: 77, src: 'manual' }));
  S.entries.find(e => e.id === 'a').fat = 24;          // 補上的體脂又自己改過
  S.entries.find(e => e.id === 'a').note = '運動後';
  S.entries = S.entries.filter(e => e.id !== 'b');     // 自己刪掉的不要跑回來
  S.entries.find(e => e.sys === 120).note = '剛起床';  // 改過匯入的那筆
  S.activity.push(act('2026-11-17', 300)); S.activity.find(a => a.date === '2026-11-16').kcal = 222;
  assert.deepEqual(undoImport(S, st), { removed: 1, restored: 1, kept: 1 });
  assert.deepEqual(S.entries.map(e => e.note || e.id), ['運動後', '剛起床', 'mine']);
  const a = S.entries[0]; assert.equal(a.fat, 24); assert.equal(a.mus, 0);
  assert.deepEqual(S.activity.map(x => x.kcal), [100, 222, 300]);
});

test('更新前留下的舊復原檔：只拿掉那一批匯入的', () => {
  const st = store(), t = 1764000000000, id = (ms, r) => 'e' + ms.toString(36) + r;
  const S = { entries: [E('a', { wt: 80, fat: 25 }), E(id(t, 'aaaa'), { wt: 78, src: 'hc' }), E(id(t + 1, 'bbbb'), { sys: 120, dia: 80, src: 'hc' }),
    E(id(t + 2, 'cccc'), { wt: 77, src: 'manual' }), E(id(t + 864e5, 'dddd'), { wt: 76, src: 'hc' })], activity: [] };
  st.setItem(UNDO_KEY, JSON.stringify({ entries: [E('a', { wt: 80 })], activity: [] }));
  assert.equal(undoImport(S, st).removed, 2);
  assert.deepEqual(S.entries.map(e => e.wt), [80, 77, 76]);
});

test('復原檔讀不懂：丟出錯誤、資料不動', () => {
  const st = store(), S = { entries: [E('a', { wt: 80 })], activity: [] };
  st.setItem(UNDO_KEY, '{}');
  assert.throws(() => undoImport(S, st)); assert.equal(S.entries.length, 1);
});

test('空間不足：不留復原，也不留更早那次的', () => {
  const { st, S } = setup();
  st.setItem = () => { throw new Error('quota'); };
  applyImport(S, { add: [rec({ wt: 70 })], merge: [] }, uid, st);
  assert.equal(hasUndo(st), false);
});
