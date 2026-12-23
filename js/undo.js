/* 匯入（Health Connect、Omron CSV、Omron 截圖）與「復原上次匯入」（不碰畫面）
 * 復原只拿掉那一次匯入的東西；匯入後自己新增或改過的記錄都留著。
 * 存檔沿用原本的 { entries, activity }（匯入前的樣子），多一欄 imp 記那次匯入動了什麼 */
import { applyHealth } from './health.js';
import { VALUE_KEYS } from './records.js';

export const UNDO_KEY = 'metapulse-v1-undo';
const clone = x => JSON.parse(JSON.stringify(x));
const dev = () => { try { return globalThis.localStorage; } catch (e) { return null; } };
const FIELDS = [...VALUE_KEYS, 'date', 'time', 'site', 'note'];
/** 記錄的內容有沒有一樣（同步後欄位順序會變，所以逐欄比） */
const same = (a, b) => FIELDS.every(k => (a[k] || 0) === (b[k] || 0));

export function hasUndo(store = dev()) { try { return !!store.getItem(UNDO_KEY); } catch (e) { return false; } }

/** 把規劃好的匯入放進 S，並記下這次動了什麼 */
export function applyImport(S, plan, uid, store = dev()) {
  const before = clone({ entries: S.entries, activity: S.activity || [] });
  applyHealth(S, { act: { add: [], update: [] }, ...plan }, uid);
  const old = new Set(before.entries.map(e => String(e.id)));
  const acts = plan.act ? [...plan.act.add, ...plan.act.update] : [];
  const imp = {
    added: clone(S.entries.filter(e => !old.has(String(e.id)))),
    filled: clone(plan.merge.map(m => ({ id: m.id, fill: m.fill }))),
    act: clone(acts),
  };
  try { store.setItem(UNDO_KEY, JSON.stringify({ ...before, imp })); }
  catch (e) { try { store.removeItem(UNDO_KEY); } catch (e2) { /* 忽略 */ } } // 空間不足：不留復原，也不留更早那次的（會復原錯）
}

/** 舊版存的復原沒有 imp：匯入前沒有、來源是匯入、而且是同一批（編號裡的時間差 5 秒內）的才算 */
function guessAdded(S, p) {
  const old = new Set((p.entries || []).map(e => String(e.id)));
  const at = e => parseInt(String(e.id).slice(1, 9), 36);
  const c = S.entries.filter(e => !old.has(String(e.id)) && (e.src === 'hc' || e.src === 'omron') && at(e) > 0);
  const first = Math.min(...c.map(at));
  return c.filter(e => at(e) - first <= 5000);
}

/** 復原上次匯入。回傳 { removed 拿掉幾筆, restored 補上的欄位改回幾筆, kept 因為改過而留下幾筆 }；存檔讀不懂時丟出錯誤，不動資料 */
export function undoImport(S, store = dev()) {
  const p = JSON.parse(store.getItem(UNDO_KEY));
  if (!p || !Array.isArray(p.entries)) throw new Error('沒有可以復原的匯入');
  const imp = p.imp || { added: guessAdded(S, p), filled: [], act: [] };
  const was = new Map(p.entries.map(e => [String(e.id), e]));
  const added = new Map(imp.added.map(e => [String(e.id), e]));
  let removed = 0, kept = 0, restored = 0;
  S.entries = S.entries.filter(e => {
    const a = added.get(String(e.id));
    if (!a) return true;
    if (same(a, e)) { removed++; return false; }
    kept++; return true;
  });
  for (const { id, fill } of imp.filled) {
    const e = S.entries.find(x => String(x.id) === String(id)), o = was.get(String(id));
    let hit = false;
    if (e) for (const k in fill) if (e[k] === fill[k]) { e[k] = (o && o[k]) || 0; hit = true; }
    if (hit) restored++;
  }
  const oldAct = new Map((p.activity || []).map(a => [a.date, a]));
  for (const a of imp.act) {
    const i = (S.activity || []).findIndex(x => x.date === a.date);
    if (i < 0 || S.activity[i].kcal !== a.kcal || S.activity[i].src !== a.src) continue;
    const o = oldAct.get(a.date);
    if (o) S.activity[i] = o; else S.activity.splice(i, 1);
  }
  store.removeItem(UNDO_KEY);
  return { removed, restored, kept };
}

export const undoText = r => '已拿掉那次匯入的 ' + r.removed + ' 筆' + (r.restored ? '、補上的 ' + r.restored + ' 筆改回原樣' : '') + (r.kept ? '；' + r.kept + ' 筆你改過，留著' : '') + '。自己加的記錄都還在。';
