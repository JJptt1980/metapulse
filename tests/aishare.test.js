import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis; globalThis.addEventListener ||= () => {}; 
const el = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : el, set: () => true, apply: () => el });
globalThis.document ||= el;   // 只要載得起來，不測畫面
const { openAi } = await import('../js/ui/aishare.js');
const { L } = await import('../js/state.js');

test('開 AI：被瀏覽器擋掉要回報失敗，開成功才算成功', () => {
  L.aiApp = 'chatgpt';
  // 照瀏覽器規格：帶 noopener 時，就算開成功也回傳 null
  const w = { opener: {} };
  globalThis.open = (u, t, f) => /noopener/.test(f || '') ? null : w;
  assert.equal(openAi(), true); assert.equal(w.opener, null);
  globalThis.open = () => null;
  assert.equal(openAi(), false);
});

test('APK：交給系統開，維持原本做法', () => {
  let f; globalThis.Capacitor = { isNativePlatform: () => true };
  globalThis.open = (u, t, x) => { f = x; return null; };
  assert.equal(openAi(), true); assert.equal(f, 'noopener');
  delete globalThis.Capacitor;
});
