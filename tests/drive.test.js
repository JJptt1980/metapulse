import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/* 假的 Google Drive：不連網路 */
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
globalThis.window = globalThis;
globalThis.google = { accounts: { oauth2: { initTokenClient: o => ({ requestAccessToken: () => o.callback({ access_token: 'fake', expires_in: 3600 }) }) } } };

let files, writes, fail;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
globalThis.fetch = async (url, opt = {}) => {
  const m = opt.method || 'GET', u = String(url), id = (u.match(/files\/([^?]+)/) || [])[1];
  if (u.includes('/about')) return json({});
  const f = fail && fail(m, u); if (f) return f;
  if (m === 'GET' && !id) return json({ files: files['metapulse.json'] ? [{ id: 'metapulse.json' }] : [] });
  if (m === 'GET') return id in files ? new Response(files[id]) : json({}, 404);
  const body = await new Response(opt.body).text();
  if (m === 'PATCH') { writes.push(['PATCH', id]); files[id] = body; return json({ id }); }
  const parts = body.split('\r\n\r\n'), name = JSON.parse(parts[1].split('\r\n--')[0]).name;
  writes.push(['POST', name]); files[name] = parts[2].slice(0, parts[2].lastIndexOf('\r\n--'));
  return json({ id: name });
};

const { S, L } = await import('../js/state.js');
const drive = await import('../js/drive.js');
const e = (id, wt) => ({ id, date: '2026-11-16', wt });
const cloud = (...entries) => JSON.stringify({ schema: 1, ts: 5, profile: {}, prefs: {}, entries, meals: [], deleted: {} });
const events = []; drive.onDrive((t, ev) => events.push([ev, t]));

// 先連線一次拿到假權杖
files = {}; writes = []; fail = null; L.driveLinked = true;
drive.connect(false); await new Promise(r => setTimeout(r, 50));

beforeEach(() => {
  files = { 'metapulse.json': cloud(e('remote', 80)) }; writes = []; fail = null; events.length = 0;
  S.entries = [e('local', 81)]; S.deleted = {}; S.ts = 10; L.drivePending = false; L.lastBackup = 0;
});
const ids = t => JSON.parse(t).entries.map(x => x.id).sort();

test('雲端讀得到：合併後才寫，兩邊的記錄都在', async () => {
  assert.equal(await drive.pushRemote(), true);
  assert.deepEqual(ids(files['metapulse.json']), ['local', 'remote']);
  assert.deepEqual(S.entries.map(x => x.id).sort(), ['local', 'remote']);
});

for (const [name, res] of [
  ['伺服器錯誤 500', () => json({}, 500)],
  ['找不到 404', () => json({}, 404)],
  ['網路斷線', () => { throw new TypeError('Failed to fetch'); }],
]) test('雲端讀取失敗時不寫入：' + name, async () => {
  const before = files['metapulse.json'];
  fail = (m, u) => m === 'GET' && u.includes('alt=media') ? res() : null;
  for (const run of [() => drive.pushRemote(), () => drive.syncNow()]) {
    L.drivePending = false; events.length = 0;
    await run();
    assert.deepEqual(writes, [], '一個字都不能寫');
    assert.equal(files['metapulse.json'], before);
    assert.equal(L.drivePending, true, '記得還沒備份，之後補傳');
    assert.equal(L.lastBackup, 0);
    assert.ok(events.some(([ev, t]) => ev === 'push-failed' && t.includes('沒有備份成功')), '要讓使用者知道');
  }
  fail = null;                                   // 恢復後補傳，兩邊都在
  assert.equal(await drive.pushRemote(), true);
  assert.deepEqual(ids(files['metapulse.json']), ['local', 'remote']);
  assert.equal(L.drivePending, false);
});

test('查檔案清單失敗：不會當成沒有檔案而新建', async () => {
  fail = (m, u) => m === 'GET' && !u.includes('alt=media') ? json({}, 503) : null;
  await drive.syncNow();
  assert.deepEqual(writes, []);
});

for (const bad of ['{"entries":[{"id":"remo', '{"error":"x"}', '[]', 'null'])
  test('雲端內容壞掉：先原樣留一份才寫新的：' + bad, async () => {
    files['metapulse.json'] = bad;
    await drive.syncNow();
    assert.deepEqual(writes.map(w => w[0]), ['POST', 'PATCH']);
    assert.match(writes[0][1], /^metapulse-broken-\d+\.json$/);
    assert.equal(files[writes[0][1]], bad);
    assert.deepEqual(ids(files['metapulse.json']), ['local']);
    assert.ok(events.some(([ev]) => ev === 'broken-kept'));
  });

test('雲端壞掉、舊的又留不起來：不蓋掉', async () => {
  files['metapulse.json'] = '壞掉';
  fail = m => m === 'POST' ? json({}, 507) : null;
  assert.equal(await drive.pushRemote(), false);
  assert.deepEqual(writes, []); assert.equal(files['metapulse.json'], '壞掉');
});

test('只有第一次讀到一半：重讀成功就照常合併', async () => {
  let n = 0;
  fail = (m, u) => m === 'GET' && u.includes('alt=media') && !n++ ? new Response('{"entr') : null;
  assert.equal(await drive.pushRemote(), true);
  assert.deepEqual(writes.map(w => w[0]), ['PATCH']);
  assert.deepEqual(ids(files['metapulse.json']), ['local', 'remote']);
});

test('雲端真的沒有檔案：新建', async () => {
  files = {};
  await drive.syncNow();
  assert.deepEqual(writes, [['POST', 'metapulse.json']]);
  assert.deepEqual(ids(files['metapulse.json']), ['local']);
});
