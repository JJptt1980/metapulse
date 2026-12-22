/* 內建食物庫「安裝包」：衛福部食藥署食品營養成分資料（data/tw-foods.json，tools/build-tw-foods.py 產生）。
 * App 本體不帶這份資料；使用者在「常用」按下載才抓，存在這支手機的 IndexedDB（metapulse-foodpack），不進備份、不同步。
 * 每列：[名稱, 俗名, 分類編號, 狀態, 熱量, 蛋白質, 碳水, 脂肪, 纖維, 一單位幾克]，都是每 100 克。 */

export const PACK_URL = 'data/tw-foods.json';
export const PACK_SIZE = '約 200 KB';

const norm = s => String(s || '').toLowerCase().replace(/[\s()（）]/g, '');

/** 搜尋：名稱開頭相符 > 名稱包含 > 俗名包含；同一級名字短的排前面 */
export function searchPack(pack, q, limit = 12) {
  const k = norm(q);
  if (!pack || !k) return [];
  const hits = [];
  for (const r of pack.rows) {
    const n = norm(r[0]);
    const lv = n.startsWith(k) ? 0 : n.includes(k) ? 1 : norm(r[1]).includes(k) ? 2 : -1;
    if (lv >= 0) hits.push([lv, n.length, r]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map(x => x[2]);
}

/** 一列 → 記一餐的品項：營養素以 100 g 為一份，預設吃一單位（有的話）或 100 g */
export function packItem(r) {
  const [name, , , state, kcal, protein, carb, fat, fiber, unit] = r;
  return {
    name: state && !name.includes(state) && /^(生|熟|乾|煮|炒|炸|烤)/.test(state) ? name + '（' + state.split(',')[0] + '）' : name,
    per: { kcal: +kcal || 0, protein: +protein || 0, carb: +carb || 0, fat: +fat || 0, fiber: +fiber || 0 },
    servingGrams: 100, fistsPerServing: null, unit: 'g', qty: +unit > 0 ? +unit : 100, slider: 1, source: 'pack', foodId: '',
  };
}

/** 檢查下載回來的檔案長得對不對 */
export function validPack(p) {
  return !!(p && p.id && p.version && Array.isArray(p.rows) && p.rows.length > 100 && Array.isArray(p.rows[0]) && p.rows[0].length >= 9);
}

/* ---------- 存取（瀏覽器才有 IndexedDB；測試不會呼叫） ---------- */
const DB = 'metapulse-foodpack', ST = 'pack';
let cache = null;
const open = () => new Promise((res, rej) => {
  const q = indexedDB.open(DB, 1);
  q.onupgradeneeded = () => q.result.createObjectStore(ST);
  q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
});
const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
  const t = db.transaction(ST, mode), r = fn(t.objectStore(ST));
  t.oncomplete = () => { db.close(); res(r && r.result); }; t.onerror = () => { db.close(); rej(t.error); };
}));

/** 讀已安裝的包；沒有就回 null */
export async function loadPack() {
  if (cache) return cache;
  try { cache = (await tx('readonly', s => s.get('tw'))) || null; } catch (e) { cache = null; }
  return cache;
}
/** 下載並安裝（ver＝App 版本，避免拿到舊快取） */
export async function installPack(ver = '') {
  const r = await fetch(PACK_URL + '?v=' + ver, { cache: 'no-store' });
  if (!r.ok) throw new Error('下載失敗（' + r.status + '）');
  const p = await r.json();
  if (!validPack(p)) throw new Error('檔案內容不對');
  await tx('readwrite', s => s.put(p, 'tw'));
  cache = p;
  return p;
}
export async function removePack() {
  await tx('readwrite', s => s.delete('tw'));
  cache = null;
}
