import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKeys, seal, open, chunk, collect, pruneParts, snapOf, diffState, snapAdd } from '../js/relaycore.js';
import { mergeStates } from '../js/sync.js';

test('同一個密碼推出同樣的金鑰和頻道，不同密碼不一樣', async () => {
  const a = await deriveKeys('測試密碼123'), b = await deriveKeys('測試密碼123'), c = await deriveKeys('別的密碼');
  assert.equal(a.keyB64, b.keyB64); assert.equal(a.topic, b.topic);
  assert.notEqual(a.topic, c.topic); assert.notEqual(a.keyB64, c.keyB64);
  assert.match(a.topic, /^mp[0-9a-f]{32}$/);
});

test('加密後解得回來；密碼不對解不開；密文看不到原文', async () => {
  const k = await deriveKeys('pw1'), k2 = await deriveKeys('pw2');
  const obj = { entries: [{ id: 'e1', date: '2026-01-01', wt: 80.5, dose: 5 }] };
  const s = await seal(obj, k.keyB64);
  assert.ok(!s.includes('"wt"') && !s.includes('80.5'));   // 密文是 base64，沒有引號和小數點；只查 wt 兩個字母會偶爾碰巧出現
  assert.deepEqual(await open(s, k.keyB64), obj);
  await assert.rejects(open(s, k2.keyB64));
});

test('切塊後亂序收也湊得回來，缺一塊不算完成', () => {
  const str = 'x'.repeat(7000) + 'END';
  const parts = chunk('m1', 'dev', str, 3000).map(p => JSON.parse(p));
  assert.equal(parts.length, 3);
  for (const p of chunk('m1', 'dev', str, 3000)) assert.ok(p.length < 4096);
  const box = {};
  assert.equal(collect(box, parts[2]), null);
  assert.equal(collect(box, parts[0]), null);
  assert.equal(collect(box, parts[1]), str);
  assert.deepEqual(box, {});
  collect(box, parts[0], 0); pruneParts(box, 13 * 3600000); assert.deepEqual(box, {});
  assert.equal(collect(box, { v: 1, id: 'x', n: 2, i: 5, p: 'a' }), null);
});

test('差異只包含改到的記錄、刪除、設定', () => {
  const S = { ts: 1, entries: [{ id: 'a', wt: 80 }, { id: 'b', wt: 81 }], meals: [], profile: { h: 170 }, prefs: {}, deleted: {}, activity: [] };
  const snap = snapOf(S);
  assert.equal(diffState(S, snap), null);
  S.entries[1] = { id: 'b', wt: 82 }; S.entries.push({ id: 'c', wt: 79 }); S.deleted = { z: 5 }; S.ts = 2;
  const d = diffState(S, snap);
  assert.deepEqual(d.entries.map(x => x.id), ['b', 'c']);
  assert.deepEqual(d.deleted, { z: 5 });
  assert.equal(d.profile, undefined);
  S.profile = { h: 171 };
  assert.deepEqual(diffState(S, snap).profile, { h: 171 });
});

test('收到差異合併進來：不會刪掉自己的記錄；記進快照後不會再送回去', () => {
  const mine = { ts: 5, entries: [{ id: 'a', wt: 80 }], meals: [], profile: { h: 170 }, prefs: { x: 1 }, deleted: {}, activity: [] };
  const d = { ts: 9, entries: [{ id: 'b', wt: 81 }] };
  const m = mergeStates(JSON.parse(JSON.stringify(mine)), { ...d, meals: [], deleted: {} });
  assert.deepEqual(m.entries.map(x => x.id).sort(), ['a', 'b']);
  assert.deepEqual(m.profile, { h: 170 }); assert.deepEqual(m.prefs, { x: 1 });
  const snap = snapAdd(snapOf(mine), d);
  const after = diffState({ ...mine, entries: m.entries }, snap);
  assert.equal(after, null);
});
